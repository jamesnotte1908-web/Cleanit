import { BadgeCheck, CalendarCheck, Check, ChevronLeft, CircleAlert, Minus, Plus, X } from 'lucide-react'
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { DENSITY_ORDER } from '../lib/analyze'
import { DENSITY_LABEL, STATUS_LABEL } from '../lib/format'
import { onToast, type Person } from '../lib/store'
import type { Density, SpotStatus } from '../lib/types'

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

// ---------- Buttons ----------

type Variant = 'primary' | 'secondary' | 'quiet' | 'danger'

const VARIANT: Record<Variant, string> = {
  primary: 'bg-sea-700 text-white active:bg-sea-800 disabled:bg-sand-300 disabled:text-ink-2',
  secondary: 'bg-white text-ink border-2 border-ink active:bg-sand-100 disabled:border-sand-300 disabled:text-sand-400',
  quiet: 'bg-sand-100 text-ink active:bg-sand-200',
  danger: 'bg-white text-coral-700 border-2 border-coral-600 active:bg-coral-50',
}

const buttonClass = (variant: Variant, small?: boolean, className?: string) =>
  cx(
    'inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors select-none',
    small ? 'min-h-11 px-4 text-base' : 'min-h-14 px-5 text-lg w-full',
    VARIANT[variant],
    className,
  )

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  small?: boolean
  icon?: ReactNode
}

export function Button({ variant = 'primary', small, icon, className, children, ...rest }: ButtonProps) {
  return (
    <button type="button" className={buttonClass(variant, small, className)} {...rest}>
      {icon}
      {children}
    </button>
  )
}

export function LinkButton({
  to,
  variant = 'primary',
  small,
  icon,
  className,
  children,
}: {
  to: string
  variant?: Variant
  small?: boolean
  icon?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <Link to={to} className={buttonClass(variant, small, className)}>
      {icon}
      {children}
    </Link>
  )
}

// ---------- Chips and meters ----------

const STATUS_STYLE: Record<SpotStatus, string> = {
  needs_cleanup: 'bg-coral-50 text-coral-700 border-coral-300',
  scheduled: 'bg-sun-50 text-sun-700 border-sun-500',
  cleaned: 'bg-leaf-50 text-leaf-700 border-leaf-600',
}

export function StatusChip({ status }: { status: SpotStatus }) {
  const Icon = status === 'needs_cleanup' ? CircleAlert : status === 'scheduled' ? CalendarCheck : Check
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm font-semibold whitespace-nowrap',
        STATUS_STYLE[status],
      )}
    >
      <Icon size={15} strokeWidth={2.5} aria-hidden />
      {STATUS_LABEL[status]}
    </span>
  )
}

/* One hue, darker for more litter. The bar count says the same thing without colour. */
const DENSITY_FILL: Record<Density, string> = {
  none: 'bg-sand-300',
  light: 'bg-coral-300',
  medium: 'bg-coral-500',
  heavy: 'bg-coral-700',
}

export function DensityMeter({ density, label = true, onDark }: { density: Density; label?: boolean; onDark?: boolean }) {
  const level = DENSITY_ORDER.indexOf(density)
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="inline-flex items-end gap-[3px]" aria-hidden>
        {[1, 2, 3].map((step) => (
          <span
            key={step}
            className={cx(
              'w-[7px] rounded-sm',
              step === 1 ? 'h-2.5' : step === 2 ? 'h-3.5' : 'h-[18px]',
              step <= level ? DENSITY_FILL[density] : onDark ? 'bg-white/35' : 'bg-sand-200',
            )}
          />
        ))}
      </span>
      {label && <span className="font-semibold">{DENSITY_LABEL[density]}</span>}
    </span>
  )
}

// ---------- People ----------

export function Avatar({ who, size = 44, tick }: { who: Person; size?: number; tick?: boolean }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      {who.photo ? (
        <img src={who.photo} alt="" className="h-full w-full rounded-full object-cover" />
      ) : (
        <span
          className="flex h-full w-full items-center justify-center rounded-full font-display font-bold text-white"
          style={{ background: who.color, fontSize: size * 0.42 }}
          aria-hidden
        >
          {who.firstName.slice(0, 1).toUpperCase()}
        </span>
      )}
      {tick && who.verified && (
        <BadgeCheck
          size={Math.max(16, size * 0.4)}
          className="absolute -right-1 -bottom-1 fill-sea-700 text-white"
          aria-label="Verified"
        />
      )}
    </span>
  )
}

export function VerifiedTick({ size = 18 }: { size?: number }) {
  return <BadgeCheck size={size} className="inline shrink-0 fill-sea-700 text-white" aria-label="Verified" />
}

// ---------- Layout bits ----------

export function TopBar({ title, back, right }: { title?: string; back?: string | true; right?: ReactNode }) {
  const navigate = useNavigate()
  return (
    <header className="sticky top-0 z-20 flex min-h-14 items-center gap-1 border-b border-sand-200 bg-sand-50 px-2">
      {back && (
        <button
          type="button"
          aria-label="Back"
          onClick={() => (back === true ? navigate(-1) : navigate(back))}
          className="flex h-12 w-12 items-center justify-center rounded-full active:bg-sand-200"
        >
          <ChevronLeft size={28} />
        </button>
      )}
      <h1 className={cx('flex-1 truncate text-xl font-bold', !back && 'pl-2')}>{title}</h1>
      {right}
    </header>
  )
}

export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-7">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

/** A hand-drawn-looking wave, used as a divider. */
export function Wave({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 12" preserveAspectRatio="none" className={cx('block h-3 w-full', className)} aria-hidden>
      <path
        d="M0 7 C 14 1, 26 1, 40 6 S 66 12, 80 6 S 106 0, 120 6 S 146 12, 160 6 S 186 0, 200 6 S 226 11, 240 5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cx('font-display font-extrabold tracking-tight', className)}>
      tide<span className="text-sea-600">crew</span>
    </span>
  )
}

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-ink/50" onClick={onClose} aria-hidden />
      <div className="sheet-up relative max-h-[88dvh] w-full max-w-[480px] overflow-y-auto rounded-t-3xl bg-sand-50 px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-2xl font-bold">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-sand-100 active:bg-sand-200"
          >
            <X size={22} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

// ---------- Form bits ----------

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-semibold">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-sm text-ink-2">{hint}</span>}
    </label>
  )
}

export const inputClass =
  'block w-full min-h-14 rounded-xl border-2 border-sand-300 bg-white px-4 text-lg placeholder:text-sand-400 focus:border-sea-700 focus:outline-none'

export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  max = 9999,
  unit,
  label,
}: {
  value: number
  onChange: (next: number) => void
  step?: number
  min?: number
  max?: number
  unit?: string
  label: string
}) {
  const set = (next: number) => onChange(Math.min(max, Math.max(min, Math.round(next * 100) / 100)))
  const round = 'flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-ink bg-white active:bg-sand-100 disabled:border-sand-300 disabled:text-sand-300'
  return (
    <div className="flex items-center justify-between gap-3" role="group" aria-label={label}>
      <button type="button" className={round} aria-label={`Less ${label}`} disabled={value <= min} onClick={() => set(value - step)}>
        <Minus size={26} />
      </button>
      <div className="text-center">
        <span className="font-display text-5xl font-extrabold">{value.toLocaleString('en-GB')}</span>
        {unit && <span className="ml-2 text-xl text-ink-2">{unit}</span>}
      </div>
      <button type="button" className={round} aria-label={`More ${label}`} disabled={value >= max} onClick={() => set(value + step)}>
        <Plus size={26} />
      </button>
    </div>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string }[]
  value: T
  onChange: (next: T) => void
  label: string
}) {
  return (
    <div className="flex rounded-xl bg-sand-200 p-1" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cx(
            'min-h-11 flex-1 rounded-lg px-2 text-base font-semibold transition-colors',
            o.value === value ? 'bg-white text-ink shadow-sm' : 'text-ink-2',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function StepDots({ step, total }: { step: number; total: number }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex gap-1.5" aria-hidden>
        {Array.from({ length: total }, (_, i) => (
          <span key={i} className={cx('h-2 rounded-full', i < step ? 'w-8 bg-sea-700' : 'w-4 bg-sand-300')} />
        ))}
      </div>
      <span className="text-sm font-semibold text-ink-2">
        Step {step} of {total}
      </span>
    </div>
  )
}

// ---------- Toasts ----------

export function Toaster() {
  const [text, setText] = useState<string | null>(null)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const off = onToast((t) => {
      setText(t)
      clearTimeout(timer)
      timer = setTimeout(() => setText(null), 2600)
    })
    return () => {
      off()
      clearTimeout(timer)
    }
  }, [])
  if (!text) return null
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[60] flex justify-center px-4" role="status">
      <div className="rise rounded-xl bg-ink px-4 py-3 text-center font-semibold text-white">{text}</div>
    </div>
  )
}
