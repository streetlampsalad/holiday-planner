import { useEffect, useId, useRef, type ReactNode } from 'react';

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

export function Dialog({ title, onClose, children }: { title: string; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog className="hp-dialog" ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => e.stopPropagation()}>
      <h3 id={id}>{title}</h3>
      {children}
    </dialog>
  );
}
