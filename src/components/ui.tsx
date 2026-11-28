import { useEffect, useRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'lantern';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-moss text-white hover:bg-[#264d42] shadow-[0_2px_0_#1d3b33]',
  secondary: 'bg-white text-ink ring-1 ring-ink/15 hover:ring-ink/30',
  ghost: 'text-ink-soft hover:text-ink hover:bg-ink/5',
  danger: 'bg-white text-[#b3261e] ring-1 ring-[#b3261e]/30 hover:bg-[#fff1ef]',
  lantern: 'bg-lantern text-night-deep hover:bg-[#ffc64f] shadow-[0_3px_0_#b97f0a,0_0_32px_rgb(255_182_39/0.35)]',
};

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  busy,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' | 'lg'; busy?: boolean }) {
  const sizes = { sm: 'h-9 px-3 text-sm rounded-lg', md: 'h-11 px-4 rounded-xl', lg: 'h-14 px-6 text-lg rounded-2xl' };
  return (
    <button
      {...rest}
      disabled={rest.disabled || busy}
      className={`inline-flex items-center justify-center gap-2 font-bold transition active:translate-y-px disabled:opacity-50 disabled:pointer-events-none ${sizes[size]} ${VARIANTS[variant]} ${className}`}
    >
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return <span aria-hidden className={`inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} />;
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-sm text-ink-soft">{hint}</span>}
    </label>
  );
}

const inputCls =
  'w-full rounded-xl bg-white px-3.5 py-2.5 text-ink ring-1 ring-ink/15 placeholder:text-ink-soft/60 focus:ring-2 focus:ring-moss focus:outline-none';

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`${inputCls} ${props.className ?? ''}`} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={`${inputCls} min-h-24 ${props.className ?? ''}`} />;
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className="m-auto w-[min(92vw,30rem)] rounded-3xl bg-white p-0 text-ink shadow-2xl backdrop:bg-night-deep/60 backdrop:backdrop-blur-sm"
    >
      {open && (
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 className="font-display text-2xl font-bold">{title}</h2>
            <button onClick={onClose} className="-m-2 rounded-full p-2 text-ink-soft hover:bg-ink/5" aria-label="Close">
              <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 5l10 10M15 5L5 15" /></svg>
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function TeamSwatch({ color, className = 'size-3' }: { color: string; className?: string }) {
  return <span aria-hidden className={`inline-block shrink-0 rounded-full ring-2 ring-white/70 ${className}`} style={{ background: color }} />;
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p role="alert" className="rounded-xl bg-[#fff1ef] px-3.5 py-2.5 text-sm font-medium text-[#9b2219] ring-1 ring-[#b3261e]/20">{children}</p>;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    lobby: 'bg-lantern-soft text-[#7a5300]',
    active: 'bg-[#d4efe3] text-moss',
    finished: 'bg-night/10 text-night',
    cancelled: 'bg-ink/5 text-ink-soft line-through',
  };
  const label: Record<string, string> = { lobby: 'In lobby', active: 'Live', finished: 'Finished', cancelled: 'Cancelled' };
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-sm font-bold ${map[status] ?? ''}`}>
      {status === 'active' && <span className="size-2 animate-pulse rounded-full bg-moss" />}
      {label[status] ?? status}
    </span>
  );
}
