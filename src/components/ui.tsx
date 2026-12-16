import {
  useEffect,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, Check, Copy, Info, Loader2, X } from 'lucide-react'
import { cn, copyText } from '../lib/utils'
import type { QuestionStatus, Toast } from '../types'

/* ------------------------------------------------------------------ Button */

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft'
type Size = 'sm' | 'md'

const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-brand text-white border border-brand/70 hover:bg-brand-2 shadow-[0_10px_30px_-14px_rgba(196,39,89,0.9)]',
  secondary:
    'bg-elevated text-ink-2 border border-line hover:bg-raised hover:text-ink hover:border-brand/40',
  ghost: 'text-ink-2 border border-transparent hover:bg-elevated hover:text-ink',
  danger:
    'bg-brand/10 text-brand-soft border border-brand/30 hover:bg-brand/20 hover:text-ink',
  soft: 'bg-brand/12 text-brand-soft border border-brand/30 hover:bg-brand/20 hover:text-ink',
}

const SIZES: Record<Size, string> = {
  sm: 'text-[11px] px-2.5 py-1.5 gap-1.5 rounded-lg',
  md: 'text-xs px-3.5 py-2 gap-2 rounded-xl',
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  size?: Size
  loading?: boolean
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center font-medium transition-all duration-150 select-none',
        'active:scale-[0.985] disabled:opacity-35 disabled:pointer-events-none cursor-pointer',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...rest}
    >
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {children}
    </button>
  )
}

export function IconButton({
  className,
  label,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex items-center justify-center w-7 h-7 rounded-lg text-ink-3 transition-all duration-150',
        'hover:bg-elevated hover:text-ink active:scale-95 disabled:opacity-25 disabled:pointer-events-none cursor-pointer',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

/** Front-page action that opens ChatGPT. */
export function BrandButton({
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-white',
        'border border-brand/70 transition-all duration-200 hover:bg-brand-2',
        'shadow-[0_14px_40px_-18px_rgba(196,39,89,1)] active:scale-[0.985]',
        'disabled:opacity-40 disabled:pointer-events-none cursor-pointer',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

/* ------------------------------------------------------------------- Inputs */

const FIELD =
  'w-full rounded-xl bg-app border border-line px-3 py-2 text-sm text-ink placeholder:text-ink-3 transition-colors focus:border-brand focus:outline-none disabled:opacity-50'

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn(FIELD, className)} {...rest} />
}

export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cn(FIELD, 'resize-y leading-relaxed', className)} {...rest} />
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cn(FIELD, 'cursor-pointer pr-8', className)} {...rest}>
      {children}
    </select>
  )
}

export function Field({
  label,
  hint,
  children,
  htmlFor,
}: {
  label: string
  hint?: string
  children: ReactNode
  htmlFor?: string
}) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-[11px] font-medium text-ink-3">
        {label}
      </label>
      {children}
      {hint && <p className="text-[11px] leading-relaxed text-ink-3">{hint}</p>}
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  id,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  description?: string
  id?: string
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-xs font-medium text-ink cursor-pointer">
          {label}
        </label>
        {description && <p className="mt-0.5 text-[11px] leading-relaxed text-ink-3">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative flex-none w-9 h-5 rounded-full border transition-colors duration-200 cursor-pointer',
          checked ? 'bg-brand border-brand' : 'bg-elevated border-line',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white transition-all duration-200',
            checked ? 'left-[18px]' : 'left-0.5 bg-ink-3',
          )}
        />
      </button>
    </div>
  )
}

export function Checkbox({
  checked,
  onChange,
  label,
  indeterminate,
  className,
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  indeterminate?: boolean
  className?: string
}) {
  return (
    <label className={cn('inline-flex items-center gap-2 cursor-pointer select-none', className)}>
      <input
        type="checkbox"
        checked={checked}
        aria-label={label}
        onChange={(event) => onChange(event.target.checked)}
        ref={(el) => {
          if (el) el.indeterminate = Boolean(indeterminate)
        }}
        className="w-3.5 h-3.5 rounded border-line bg-app accent-[var(--color-brand)] cursor-pointer"
      />
      <span className="text-xs text-ink-2">{label}</span>
    </label>
  )
}

/** Small selectable pill used for filters, formats and modes. */
export function Chip({
  active = false,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-all duration-150 cursor-pointer',
        active
          ? 'border-brand/50 bg-brand/15 text-ink'
          : 'border-line bg-surface text-ink-3 hover:border-brand/30 hover:text-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className,
  label,
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ id: T; label: string; icon?: ReactNode }>
  className?: string
  label?: string
}) {
  return (
    <div
      role="tablist"
      aria-label={label ?? 'View'}
      className={cn('inline-flex items-center gap-0.5 rounded-xl border border-line bg-app p-0.5', className)}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="tab"
          aria-selected={value === option.id}
          onClick={() => onChange(option.id)}
          className={cn(
            'inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-[11px] transition-colors cursor-pointer',
            value === option.id
              ? 'bg-brand/15 text-ink'
              : 'text-ink-3 hover:bg-elevated hover:text-ink',
          )}
        >
          {option.icon}
          {option.label}
        </button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ Panels */

export function Card({
  children,
  className,
  title,
  subtitle,
  action,
}: {
  children?: ReactNode
  className?: string
  title?: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
}) {
  return (
    <section className={cn('rounded-2xl border border-line bg-surface', className)}>
      {(title || action) && (
        <header className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-3">
          <div className="min-w-0">
            {title && <h2 className="text-xs font-semibold tracking-wide text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[11px] text-ink-3">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      {children}
    </section>
  )
}

export function ProgressBar({
  value,
  className,
  tone = 'brand',
  height = 'h-1.5',
  label,
}: {
  value: number
  className?: string
  tone?: 'brand' | 'emerald' | 'amber'
  height?: string
  label?: string
}) {
  const width = Math.max(0, Math.min(100, Math.round(value)))
  const color =
    tone === 'emerald' ? 'bg-emerald-400' : tone === 'amber' ? 'bg-amber-400' : 'bg-brand-2'
  return (
    <div
      role="progressbar"
      aria-valuenow={width}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label ?? 'Progress'}
      className={cn('w-full overflow-hidden rounded-full bg-elevated', height, className)}
    >
      <div
        className={cn('h-full rounded-full transition-all duration-500 ease-out', color)}
        style={{ width: `${width}%` }}
      />
    </div>
  )
}

/* ------------------------------------------------------------------ Status */

const STATUS_STYLE: Record<QuestionStatus, { label: string; className: string; dot: string }> = {
  pending: { label: 'Pending', className: 'text-ink-3 border-line bg-elevated', dot: 'bg-ink-3' },
  processing: {
    label: 'Processing',
    className: 'text-brand-soft border-brand/40 bg-brand/10',
    dot: 'bg-brand-soft animate-pulse',
  },
  completed: {
    label: 'Answered',
    className: 'text-emerald-300 border-emerald-500/25 bg-emerald-500/10',
    dot: 'bg-emerald-400',
  },
  paused: { label: 'Paused', className: 'text-amber-300 border-amber-500/25 bg-amber-500/10', dot: 'bg-amber-400' },
  skipped: { label: 'Skipped', className: 'text-ink-3 border-line bg-surface', dot: 'bg-ink-3' },
  failed: { label: 'Failed', className: 'text-rose-300 border-rose-500/25 bg-rose-500/10', dot: 'bg-rose-400' },
}

export function StatusBadge({ status, className }: { status: QuestionStatus; className?: string }) {
  const style = STATUS_STYLE[status] ?? STATUS_STYLE.pending
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium',
        style.className,
        className,
      )}
    >
      <span className={cn('w-1.5 h-1.5 rounded-full', style.dot)} />
      {style.label}
    </span>
  )
}

export function Badge({
  children,
  tone = 'neutral',
  className,
}: {
  children: ReactNode
  tone?: 'neutral' | 'brand' | 'emerald' | 'amber' | 'red'
  className?: string
}) {
  const tones = {
    neutral: 'border-line bg-elevated text-ink-3',
    brand: 'border-brand/30 bg-brand/10 text-brand-soft',
    emerald: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300',
    amber: 'border-amber-500/25 bg-amber-500/10 text-amber-300',
    red: 'border-rose-500/25 bg-rose-500/10 text-rose-300',
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium tracking-wide',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

/* ------------------------------------------------------------------- Modal */

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = 'max-w-lg',
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  footer?: ReactNode
  width?: string
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previous
    }
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 animate-fade-in backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'w-full overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl animate-pop',
          width,
        )}
      >
        <header className="flex items-start justify-between gap-4 border-b border-line-soft px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-ink">{title}</h2>
            {description && <p className="mt-1 text-[11px] leading-relaxed text-ink-3">{description}</p>}
          </div>
          <IconButton label="Close dialog" onClick={onClose}>
            <X className="w-4 h-4" />
          </IconButton>
        </header>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-line-soft bg-app/60 px-5 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>,
    document.body,
  )
}

/* -------------------------------------------------------------- Empty state */

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon: ReactNode
  title: string
  description?: string
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-brand/25 bg-brand/10 text-brand-soft">
        {icon}
      </div>
      <h3 className="text-sm font-medium text-ink">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-ink-3">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

/* ------------------------------------------------------------------ Toasts */

export function ToastViewport({
  toasts,
  dismiss,
  onAction,
}: {
  toasts: Toast[]
  dismiss: (id: string) => void
  onAction?: (action: NonNullable<Toast['action']>) => void
}) {
  return createPortal(
    <div className="pointer-events-none fixed bottom-24 left-1/2 z-[60] flex w-full max-w-md -translate-x-1/2 flex-col gap-2 px-4">
      {toasts.map((toast) => (
        <ToastRow key={toast.id} toast={toast} dismiss={dismiss} onAction={onAction} />
      ))}
    </div>,
    document.body,
  )
}

function ToastRow({
  toast,
  dismiss,
  onAction,
}: {
  toast: Toast
  dismiss: (id: string) => void
  onAction?: (action: NonNullable<Toast['action']>) => void
}) {
  useEffect(() => {
    const timeout = toast.kind === 'error' ? 8000 : toast.action ? 9000 : 4500
    const timer = setTimeout(() => dismiss(toast.id), timeout)
    return () => clearTimeout(timer)
  }, [toast.id, toast.kind, toast.action, dismiss])

  const icon =
    toast.kind === 'success' ? (
      <Check className="w-3.5 h-3.5 text-emerald-400" />
    ) : toast.kind === 'error' ? (
      <AlertCircle className="w-3.5 h-3.5 text-brand-soft" />
    ) : (
      <Info className="w-3.5 h-3.5 text-brand-soft" />
    )

  return (
    <div
      role="status"
      className={cn(
        'pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-elevated/95 px-3.5 py-2.5 shadow-xl backdrop-blur-md animate-rise',
        toast.kind === 'error' ? 'border-brand/40' : 'border-line',
      )}
    >
      <span className="mt-0.5 flex-none">{icon}</span>
      <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink-2">{toast.message}</p>
      {toast.action && onAction && (
        <button
          type="button"
          onClick={() => {
            onAction(toast.action!)
            dismiss(toast.id)
          }}
          className="flex-none cursor-pointer rounded-md border border-brand/40 bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand-soft transition-colors hover:bg-brand/20 hover:text-ink"
        >
          {toast.action.label}
        </button>
      )}
      <IconButton label="Dismiss notification" onClick={() => dismiss(toast.id)} className="-mr-1 -mt-1">
        <X className="w-3 h-3" />
      </IconButton>
    </div>
  )
}

/* -------------------------------------------------------------- Small utils */

export function SectionTitle({
  icon,
  title,
  description,
  action,
}: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        {icon && (
          <div className="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-brand/25 bg-brand/10 text-brand-soft">
            {icon}
          </div>
        )}
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-ink">{title}</h1>
          {description && <p className="mt-0.5 max-w-2xl text-[11px] leading-relaxed text-ink-3">{description}</p>}
        </div>
      </div>
      {action}
    </div>
  )
}

export function CopyButton({
  text,
  label = 'Copy',
  className,
  size = 'sm',
}: {
  text: string
  label?: string
  className?: string
  size?: Size
}) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      size={size}
      variant="secondary"
      className={className}
      onClick={async () => {
        const ok = await copyText(text)
        setCopied(ok)
        setTimeout(() => setCopied(false), 1800)
      }}
    >
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
      {copied ? 'Copied' : label}
    </Button>
  )
}
