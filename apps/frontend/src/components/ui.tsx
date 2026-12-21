import { createContext, forwardRef, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Loader2, CheckCircle2, AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { ApiError } from '@/lib/api';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ── Buttons ───────────────────────────────────────────────────────────
type Variant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
const variants: Record<Variant, string> = {
  // Accent-coloured pill button.
  primary: 'bg-copper-500 text-white font-bold hover:bg-copper-600 border-transparent shadow-copper hover:-translate-y-px',
  secondary: 'bg-white text-brand-800 hover:border-brand-800 border-slate-200',
  danger: 'bg-white text-red-700 hover:bg-red-50 border-red-200',
  ghost: 'bg-transparent text-slate-600 hover:bg-slate-100 hover:text-brand-800 border-transparent shadow-none',
  success: 'bg-[#25d366] text-white font-bold hover:bg-[#1fb955] border-transparent',
};
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode }>(
  ({ variant = 'secondary', size = 'md', loading, icon, className, children, disabled, ...p }, ref) => (
    <button
      ref={ref}
      type="button"
      disabled={disabled || loading}
      className={cx(
        'inline-flex items-center justify-center gap-1.5 rounded-full border font-semibold transition duration-200 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none disabled:hover:translate-y-0',
        size === 'sm' ? 'px-3 py-1.5 text-xs' : 'px-5 py-2.5 text-sm',
        variants[variant],
        className,
      )}
      {...p}
    >
      {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : icon}
      {children}
    </button>
  ),
);

// ── Form controls ─────────────────────────────────────────────────────
export function Field({ label, error, hint, children, required, className }: { label: string; error?: string | null; hint?: string; children: ReactNode; required?: boolean; className?: string }) {
  return (
    <label className={cx('block', className)}>
      <span className="label">{label}{required && <span className="text-red-600"> *</span>}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600" role="alert">{error}</span>}
    </label>
  );
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} className={cx('input', className)} {...p} />);
/** Password box with an eye button that shows/hides what is typed. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(({ className, ...p }, ref) => {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const label = visible ? t('auth.hidePassword') : t('auth.showPassword');
  return (
    <div className="relative">
      <input ref={ref} type={visible ? 'text' : 'password'} className={cx('input pe-11', className)} autoCapitalize="off" autoCorrect="off" spellCheck={false} {...p} />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        onMouseDown={(e) => e.preventDefault()} // keep the cursor in the password box
        aria-label={label}
        aria-pressed={visible}
        title={label}
        className="absolute inset-y-0 end-0 grid w-11 place-items-center rounded-e-xl text-slate-400 transition-colors hover:text-brand-700 focus-visible:text-brand-700"
      >
        {visible ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
      </button>
    </div>
  );
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => <textarea ref={ref} rows={3} className={cx('input', className)} {...p} />);
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & { placeholder?: string }>(({ className, children, placeholder, ...p }, ref) => (
  <select ref={ref} className={cx('input pe-8', className)} {...p}>
    {placeholder !== undefined && <option value="">{placeholder}</option>}
    {children}
  </select>
));
export function Checkbox({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" className="h-4 w-4 rounded border-slate-300 accent-copper-600 focus:ring-copper-500" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

// ── Layout pieces ─────────────────────────────────────────────────────
export function Card({ title, actions, children, className, bodyClass }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx('card', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-6">
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-brand-800">{title}</h2>
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        </header>
      )}
      <div className={cx('p-4 sm:p-6', bodyClass)}>{children}</div>
    </section>
  );
}
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold text-brand-800 sm:text-[2.1rem] sm:leading-tight">{title}</h1>
        {subtitle && <div className="mt-1.5 text-sm text-slate-500">{subtitle}</div>}
      </div>
      <div className="flex w-full flex-wrap gap-2 sm:w-auto">{actions}</div>
    </div>
  );
}
export const Spinner = () => {
  const { t } = useTranslation();
  return <div className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />{t('common.loading')}</div>;
};
export const Empty = ({ children }: { children: ReactNode }) => <div className="px-4 py-10 text-center text-sm text-slate-400">{children}</div>;

// ── Status badges (colour + text, never colour alone) ─────────────────
const tone: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  red: 'bg-red-50 text-red-800 ring-red-600/20',
  blue: 'bg-brand-50 text-brand-700 ring-brand-600/20',
  gray: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  copper: 'bg-copper-100 text-copper-800 ring-copper-600/20',
  violet: 'bg-violet-50 text-violet-800 ring-violet-600/20',
};
const STATUS_TONE: Record<string, keyof typeof tone> = {
  CONFIRMED: 'green', COMPLETED: 'green', DONE: 'green', VERIFIED: 'green', PAID: 'green', READY: 'green', DEPOSIT_PAID: 'green', ACTIVE: 'blue',
  REQUESTED: 'amber', PENDING_CONFIRMATION: 'amber', PENDING: 'amber', BOOKING_PENDING: 'amber', RESCHEDULED: 'amber', CHANGED: 'amber', ALMOST_READY: 'amber',
  ON_HOLD: 'amber', DEPOSIT_PENDING: 'amber', PARTIALLY_PAID: 'amber', medium: 'amber', HIGH: 'amber', ENQUIRY: 'violet',
  BOOKED: 'blue', RECEIVED: 'blue', PLANNED: 'blue', IN_PROGRESS: 'blue', OPEN: 'blue', low: 'gray', LOW: 'gray', MEDIUM: 'blue',
  CANCELLED: 'red', NO_SHOW: 'red', NOT_BOOKED: 'red', NOT_ARRANGED: 'red', REJECTED: 'red', ATTENTION: 'red', high: 'red', URGENT: 'red', REFUNDED: 'gray',
  REPLACED: 'gray', NOT_STARTED: 'gray', PROCESSING: 'amber', FAILED: 'red', APPLIED: 'green', DISCARDED: 'gray',
};
export function Badge({ children, color = 'gray', className }: { children: ReactNode; color?: keyof typeof tone; className?: string }) {
  return <span className={cx('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', tone[color], className)}><span aria-hidden className="h-1.5 w-1.5 rounded-full bg-current opacity-70" />{children}</span>;
}
export function StatusBadge({ group, value }: { group: string; value?: string | null }) {
  const { t } = useTranslation();
  if (!value) return <span className="text-slate-400">—</span>;
  return <Badge color={STATUS_TONE[value] ?? 'gray'}>{t(`enums.${group}.${value}`)}</Badge>;
}

// ── Modal ─────────────────────────────────────────────────────────────
export function Modal({ open, onClose, title, children, footer, wide, xl }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean; xl?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Callers pass a fresh onClose each render; keep it in a ref so the effect below runs only when the modal opens.
  // Otherwise it re-ran on every keystroke and yanked focus back to the first field.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseRef.current();
    document.addEventListener('keydown', onKey);
    // First form field, not the header's close button (which comes first in the DOM).
    (ref.current?.querySelector<HTMLElement>('input,select,textarea') ?? ref.current?.querySelector<HTMLElement>('button'))?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-900/50 p-2 backdrop-blur-sm sm:p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={cx('w-full rounded-card bg-white shadow-lift ring-1 ring-brand-900/5', xl ? 'max-w-7xl' : wide ? 'max-w-4xl' : 'max-w-xl')}>
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <h2 className="text-lg font-bold text-brand-800">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-full p-1.5 text-slate-500 hover:bg-slate-100" aria-label="close"><X className="h-5 w-5" /></button>
        </div>
        <div className={cx('overflow-y-auto px-6 py-5', xl ? 'max-h-[78vh]' : 'max-h-[70vh]')}>{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 rounded-b-card border-t border-slate-200 bg-slate-50 px-6 py-3.5">{footer}</div>}
      </div>
    </div>
  );
}

// ── Tabs ──────────────────────────────────────────────────────────────
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string; badge?: ReactNode }[]; value: T; onChange: (k: T) => void }) {
  return (
    <div className="mb-4 overflow-x-auto">
      <nav className="inline-flex gap-1 rounded-full border border-slate-200 bg-white p-1 shadow-soft" role="tablist">
        {tabs.map((tb) => (
          <button
            key={tb.key}
            role="tab"
            type="button"
            aria-selected={value === tb.key}
            onClick={() => onChange(tb.key)}
            className={cx('flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-semibold transition', value === tb.key ? 'bg-brand-800 text-white' : 'text-slate-500 hover:text-brand-800')}
          >
            {tb.label}{tb.badge}
          </button>
        ))}
      </nav>
    </div>
  );
}

// ── Toasts ────────────────────────────────────────────────────────────
type Toast = { id: number; kind: 'ok' | 'error'; text: string };
const ToastCtx = createContext<(kind: Toast['kind'], text: string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, kind, text }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), kind === 'error' ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 end-4 z-[60] flex flex-col gap-2" aria-live="polite">
        {items.map((i) => (
          <div key={i.id} className={cx('pointer-events-auto flex max-w-sm items-start gap-2 rounded-2xl px-4 py-3 text-sm font-medium shadow-lift', i.kind === 'ok' ? 'bg-brand-800 text-white' : 'bg-red-700 text-white')}>
            {i.kind === 'ok' ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />}
            {i.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** Returns helpers to show success / translated API errors. */
export function useNotify() {
  const push = useContext(ToastCtx);
  const { t } = useTranslation();
  return {
    ok: (text?: string) => push('ok', text ?? t('common.saved')),
    error: (e: unknown) => push('error', errorMessage(e, t)),
  };
}

export function errorMessage(e: unknown, t: (k: string) => string): string {
  if (e instanceof ApiError) {
    const key = `errors.${e.code}`;
    const msg = t(key);
    return msg === key ? t('errors.generic') : msg;
  }
  return t('errors.generic');
}

/** Maps validation issues returned by the API to a { field: message } object. */
export function fieldErrors(e: unknown, t: (k: string) => string): Record<string, string> {
  if (!(e instanceof ApiError) || !e.issues) return {};
  const out: Record<string, string> = {};
  for (const i of e.issues) {
    const k = `errors.${i.message}`;
    const byMsg = t(k);
    const byCode = t(`errors.${i.code}`);
    out[i.path] = byMsg !== k ? byMsg : byCode !== `errors.${i.code}` ? byCode : t('errors.invalid_type');
  }
  return out;
}
