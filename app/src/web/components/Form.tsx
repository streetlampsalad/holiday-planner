// One dialog form for every action that needs a few values.
import { useState } from 'react';
import { PlaceSearch, type PlaceValue } from './PlaceSearch.tsx';
import { Dialog, Message } from './ui.tsx';

export type Value = string | boolean | PlaceValue | string[];
export type Values = Record<string, Value>;
export interface Field {
  key: string;
  label: string;
  type?: 'text' | 'number' | 'date' | 'time' | 'textarea' | 'select' | 'checkbox' | 'checks' | 'place';
  options?: { value: string; label: string }[];
  value?: Value;
  required?: boolean;
  /** Told as soon as the person changes it, for a choice that is kept whatever they do next. */
  onChange?(value: Value): void;
  /** Only shown when this returns true. */
  when?(values: Values): boolean;
  /** A starting value that follows the other fields until the person types their own. */
  suggest?(values: Values): string;
}
export interface FormSpec {
  title: string;
  message?: string;
  fields?: Field[];
  submit: string;
  danger?: boolean;
  places?: { id: string; name: string }[];
  /** Shown under the fields, for the values as they are now. */
  extra?(values: Values): React.ReactNode;
  run(values: Values, changed: Set<string>): Promise<unknown> | unknown;
}

export function FormDialog({ spec, onClose }: { spec: FormSpec; onClose(): void }) {
  const fields = spec.fields ?? [];
  const [values, setValues] = useState<Values>(() => Object.fromEntries(fields.map((f) => [f.key, f.value ?? (f.type === 'checkbox' ? false : f.type === 'checks' ? [] : f.type === 'place' ? null : f.type === 'select' ? f.options?.[0]?.value ?? '' : '')])));
  const [changed] = useState(() => new Set<string>());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: string, value: Value) => {
    changed.add(key);
    fields.find((f) => f.key === key)?.onChange?.(value);
    setValues((v) => {
      const next = { ...v, [key]: value };
      for (const f of fields) if (f.suggest && !changed.has(f.key)) next[f.key] = f.suggest(next);
      return next;
    });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const missing = fields.find((f) => f.required && (!f.when || f.when(values)) && (values[f.key] === '' || values[f.key] === null));
    if (missing) return setError(`Fill in ${missing.label.toLowerCase()}`);
    setBusy(true);
    try {
      await spec.run(values, changed);
      onClose();
    } catch (problem) {
      setError((problem as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog title={spec.title} onClose={onClose}>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <div className="dialog-body">
          {spec.message && <p>{spec.message}</p>}
          {fields.filter((f) => !f.when || f.when(values)).map((field) => {
            const value = values[field.key];
            if (field.type === 'place') {
              return <PlaceSearch key={field.key} label={field.label} places={spec.places ?? []} value={value as PlaceValue} onChange={(v) => set(field.key, v)} />;
            }
            if (field.type === 'checkbox') {
              return (
                <label key={field.key} className="hp-checkbox">
                  <input type="checkbox" checked={value as boolean} onChange={(e) => set(field.key, e.target.checked)} />{field.label}
                </label>
              );
            }
            if (field.type === 'checks') {
              const chosen = value as string[];
              return (
                <fieldset key={field.key} className="stack stack--tight">
                  <legend>{field.label}</legend>
                  {field.options!.map((o) => (
                    <label key={o.value} className="hp-checkbox">
                      <input type="checkbox" checked={chosen.includes(o.value)} onChange={(e) => set(field.key, e.target.checked ? [...chosen, o.value] : chosen.filter((c) => c !== o.value))} />{o.label}
                    </label>
                  ))}
                </fieldset>
              );
            }
            return (
              <label key={field.key} className="hp-field">
                <span className="hp-field__label">{field.label}</span>
                {field.type === 'select' ? (
                  <select className="hp-select" aria-label={field.label} value={value as string} onChange={(e) => set(field.key, e.target.value)}>
                    {field.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : field.type === 'textarea' ? (
                  <textarea className="hp-input" aria-label={field.label} rows={3} value={value as string} onChange={(e) => set(field.key, e.target.value)} />
                ) : (
                  <input className="hp-input" aria-label={field.label} type={field.type === 'date' || field.type === 'time' ? field.type : 'text'} inputMode={field.type === 'number' ? 'decimal' : undefined}
                    value={value as string} onChange={(e) => set(field.key, e.target.value)} />
                )}
              </label>
            );
          })}
          {spec.extra?.(values)}
          {error && <Message kind="danger">{error}</Message>}
        </div>
        <div className="hp-dialog__actions">
          <button type="button" className="hp-button hp-button--quiet" onClick={onClose}>Cancel</button>
          <button type="submit" className={`hp-button ${spec.danger ? 'hp-button--danger' : 'hp-button--primary'}`} disabled={busy}>{busy ? 'Working…' : spec.submit}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** A typed number, or null when the box is empty. Text that is not a number is refused. */
export function numberOf(value: Value | undefined, label: string): number | null {
  const text = String(value ?? '').replace(/,/g, '').trim();
  if (!text) return null;
  const number = Number(text);
  if (!Number.isFinite(number)) throw new Error(`${label} must be a number`);
  return number;
}
