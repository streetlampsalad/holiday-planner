import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

export const Icon = ({ name, small = true }: { name: string; small?: boolean }) => (
  <span className={`hp-icon${small ? ' hp-icon--small' : ''} hp-icon--${name}`} aria-hidden="true" />
);

export function IconButton({ icon, label, ...rest }: { icon: string; label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="hp-icon-button" aria-label={label} title={label} {...rest}>
      <Icon name={icon} />
    </button>
  );
}

/** Long text cut to three lines, with a button to read the rest. Shorter text has no button (UX-13). */
export function Clamped({ children }: { children: ReactNode }) {
  const text = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  // Measured after every change, and again when the width changes. Open text has nothing cut to measure.
  const measure = () => {
    const box = text.current;
    // None once its row has been removed, which the size watcher can still report.
    if (box?.classList.contains('is-cut')) setLong(box.scrollHeight > box.clientHeight + 1);
  };
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    const watch = new ResizeObserver(measure);
    watch.observe(text.current!);
    return () => watch.disconnect();
  }, []);
  return (
    <span className="clamped">
      <span ref={text} className={`clamped__text${open ? '' : ' is-cut'}`}>{children}</span>
      {long && <button type="button" className="hp-button hp-button--compact hp-button--quiet" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show more'}</button>}
    </span>
  );
}

export function Badge({ kind, icon, children }: { kind?: string; icon?: string; children: ReactNode }) {
  return (
    <span className={`hp-badge${kind ? ` hp-badge--${kind}` : ''}`}>
      {icon && <Icon name={icon} />}
      {children}
    </span>
  );
}

export function Message({ kind, children }: { kind?: 'warning' | 'danger' | 'success'; children: ReactNode }) {
  const icon = kind === 'warning' ? 'triangle-alert' : kind === 'danger' ? 'circle-alert' : kind === 'success' ? 'circle-check' : 'info';
  return (
    <div className={`hp-message${kind ? ` hp-message--${kind}` : ''}`} role={kind === 'danger' ? 'alert' : undefined}>
      <Icon name={icon} />
      <div>{children}</div>
    </div>
  );
}

export function Dialog({ title, wide, onClose, children }: { title: string; wide?: boolean; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog className={`hp-dialog${wide ? ' hp-dialog--wide' : ''}`} ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.stopPropagation()}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}

/** Actions wanted rarely, behind one button. */
export function Menu({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!ref.current!.contains(e.target as Node)) setOpen(false); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('pointerdown', away);
    addEventListener('focusin', away);
    addEventListener('keydown', escape);
    return () => { removeEventListener('pointerdown', away); removeEventListener('focusin', away); removeEventListener('keydown', escape); };
  }, [open]);
  return (
    <div className="hp-menu" ref={ref}>
      <IconButton icon="ellipsis" label={label} aria-expanded={open} onClick={() => setOpen(!open)} />
      {open && <div className="hp-menu__list" onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

/** One panel at a time, chosen by its tab. The arrow keys move between tabs. */
export function Tabs({ label, tabs, chosen, onChoose }: {
  label: string;
  tabs: { id: string; title: string; count?: number; panel: ReactNode }[];
  chosen: string;
  onChoose(id: string): void;
}) {
  const id = useId();
  const current = tabs.find((t) => t.id === chosen) ?? tabs[0];
  const move = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    const next = (tabs.indexOf(current) + by + tabs.length) % tabs.length;
    onChoose(tabs[next].id);
    (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return (
    <div className="stack">
      <div className="hp-tabs" role="tablist" aria-label={label} onKeyDown={move}>
        {tabs.map((t) => (
          <button key={t.id} type="button" role="tab" id={`${id}-${t.id}`} aria-selected={t === current} aria-controls={`${id}-panel`} tabIndex={t === current ? 0 : -1} onClick={() => onChoose(t.id)}>
            {t.title}{t.count ? <span className="hp-caption"> {t.count}</span> : null}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${current.id}`}>{current.panel}</div>
    </div>
  );
}
