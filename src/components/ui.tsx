import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react'

export function Button({ variant = 'primary', busy, children, className = '', ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'ghost' | 'danger'; busy?: boolean }) {
  const styles = {
    primary: 'bg-brand text-white hover:bg-brand-dark',
    ghost: 'border border-[#cfccc3] bg-white hover:bg-[#efede7]',
    danger: 'border border-red-300 bg-white text-red-700 hover:bg-red-50',
  }[variant]
  return (
    <button type="button" {...p} disabled={p.disabled || busy}
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 font-semibold transition disabled:opacity-50 ${styles} ${className}`}>
      {busy && <Loader2 className="size-4 animate-spin" />}{children}
    </button>
  )
}
export const Card = ({ children, className = '' }: { children: ReactNode; className?: string }) =>
  <section className={`rounded-2xl border border-[#e4e1d8] bg-white p-5 shadow-sm ${className}`}>{children}</section>

export const Field = ({ label, error, children }: { label: string; error?: string; children: ReactNode }) =>
  <label className="block space-y-1"><span className="text-sm font-semibold">{label}</span>{children}
    {error && <span className="block text-sm text-red-700">{error}</span>}</label>

export const Header = ({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) =>
  <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="font-display text-3xl font-semibold">{title}</h1>{hint && <p className="text-[#5d6477]">{hint}</p>}</div>
    <div className="flex flex-wrap gap-2">{children}</div>
  </header>

export function Alert({ kind = 'error', children }: { kind?: 'error' | 'ok' | 'info'; children: ReactNode }) {
  const s = { error: 'border-red-200 bg-red-50 text-red-800', ok: 'border-emerald-200 bg-emerald-50 text-emerald-900', info: 'border-amber-200 bg-amber-50 text-amber-900' }[kind]
  const Icon = kind === 'ok' ? CheckCircle2 : AlertCircle
  return <div role={kind === 'error' ? 'alert' : 'status'} className={`flex gap-2 rounded-lg border p-3 ${s}`}><Icon className="mt-0.5 size-5 shrink-0" /><div>{children}</div></div>
}
export const Badge = ({ tone = 'gray', children }: { tone?: 'gray' | 'green' | 'yellow' | 'red' | 'blue'; children: ReactNode }) =>
  <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${{ gray: 'bg-stone-200 text-stone-700', green: 'bg-emerald-100 text-emerald-800',
    yellow: 'bg-yellow-200 text-yellow-900', red: 'bg-red-100 text-red-800', blue: 'bg-sky-100 text-sky-800' }[tone]}`}>{children}</span>

export const Table = ({ head, children }: { head: string[]; children: ReactNode }) =>
  <div className="overflow-x-auto"><table className="w-full border-collapse"><thead><tr>{head.map((h, i) => <th key={h + i}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-ink/60 p-4" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          <button aria-label="Fechar" onClick={onClose}><X className="size-5" /></button>
        </div>
        {children}
      </div>
    </div>
  )
}
export function State({ q, empty }: { q: { isLoading: boolean; error: Error | null }; empty?: boolean }) {
  if (q.isLoading) return <p className="flex items-center gap-2 py-6 text-[#5d6477]"><Loader2 className="size-4 animate-spin" />Carregando</p>
  if (q.error) return <Alert>{q.error.message}</Alert>
  if (empty) return <p className="py-6 text-[#5d6477]">Nada para mostrar.</p>
  return null
}
